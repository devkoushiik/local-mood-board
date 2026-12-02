import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BottomHud } from './components/BottomHud';
import { CreditBar } from './components/CreditBar';
import { SelectionBar } from './components/SelectionBar';
import { Toast, ToastData } from './components/Toast';
import {
  clampZoom,
  computeFitViewport,
  rectsIntersect,
  screenToWorld,
  zoomAtPoint,
} from './engine/coordinates';
import {
  hitTestHandle,
  hitTestItem,
  renderBoard,
} from './engine/renderer';
import {
  clearBoardStorage,
  getInitialTheme,
  loadBoard,
  saveBlob,
  saveItemsSnapshot,
  saveTheme,
  saveViewport,
} from './storage/db';
import {
  CanvasItem,
  HandlePosition,
  Point,
  Rect,
  ThemeMode,
  ToolMode,
  ViewportState,
} from './types/board';
import {
  calculateInitialDisplaySize,
  copySelectionToClipboard,
  createImageBitmapFromBlob,
  extractImagesFromClipboardEvent,
  extractImagesFromDataTransfer,
  isImageFile,
} from './utils/clipboard';

type InteractionState =
  | { type: 'none' }
  | { type: 'pan'; startScreen: Point; startPan: Point }
  | {
      type: 'drag';
      startWorld: Point;
      initialPositions: Map<string, Point>;
      beforeSnapshot: CanvasItem[];
      moved: boolean;
    }
  | {
      type: 'resize';
      itemId: string;
      handle: HandlePosition;
      origRect: Rect;
      aspect: number;
      beforeSnapshot: CanvasItem[];
      moved: boolean;
    }
  | {
      type: 'marquee';
      startWorld: Point;
      currentWorld: Point;
      additive: boolean;
      initialSelected: Set<string>;
    };

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function cloneItems(items: CanvasItem[]): CanvasItem[] {
  return items.map((item) => ({ ...item }));
}

const DEFAULT_VIEWPORT: ViewportState = {
  panX: typeof window !== 'undefined' ? window.innerWidth / 2 : 0,
  panY: typeof window !== 'undefined' ? window.innerHeight / 2 : 0,
  zoom: 1,
};

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Mutable engine refs for 60fps canvas rendering
  const itemsRef = useRef<CanvasItem[]>([]);
  const blobsRef = useRef<Map<string, Blob>>(new Map());
  const bitmapsRef = useRef<Map<string, ImageBitmap>>(new Map());
  const viewportRef = useRef<ViewportState>(DEFAULT_VIEWPORT);
  const selectedIdsRef = useRef<Set<string>>(new Set());
  const hoveredIdRef = useRef<string | null>(null);
  const hoveredHandleRef = useRef<HandlePosition | null>(null);
  const marqueeRef = useRef<Rect | null>(null);
  const interactionRef = useRef<InteractionState>({ type: 'none' });
  const initialTheme = getInitialTheme();
  const spacePressedRef = useRef(false);
  const themeRef = useRef<ThemeMode>(initialTheme);
  const toolRef = useRef<ToolMode>('select');
  const lastPointerScreenRef = useRef<Point | null>(null);
  const pasteCascadeRef = useRef<{ x: number; y: number; count: number }>({
    x: 0,
    y: 0,
    count: 0,
  });
  const copyFlashRef = useRef<{ until: number; ids: Set<string> }>({
    until: 0,
    ids: new Set(),
  });

  // Undo / Redo stacks
  const undoStackRef = useRef<CanvasItem[][]>([]);
  const redoStackRef = useRef<CanvasItem[][]>([]);

  // React UI state synced cleanly for HUD / overlays
  const [itemsState, setItemsState] = useState<CanvasItem[]>([]);
  const [selectedIdsState, setSelectedIdsState] = useState<Set<string>>(new Set());
  const [viewportState, setViewportState] = useState<ViewportState>(DEFAULT_VIEWPORT);
  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 720,
  });
  const [theme, setTheme] = useState<ThemeMode>(initialTheme);
  const [tool, setTool] = useState<ToolMode>('select');
  const [isInteracting, setIsInteracting] = useState(false);
  const [isDraggingFileOver, setIsDraggingFileOver] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);
  const [cursorStyle, setCursorStyle] = useState<string>('default');
  const [toast, setToast] = useState<ToastData | null>(null);

  const rafIdRef = useRef<number | null>(null);
  const viewportSaveTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const toastCounterRef = useRef(0);
  const dragEnterCounterRef = useRef(0);

  const showToast = useCallback((message: string, isError = false) => {
    toastCounterRef.current += 1;
    const id = toastCounterRef.current;
    setToast({ id, message, isError });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast((curr) => (curr?.id === id ? null : curr));
    }, 1800);
  }, []);

  const scheduleViewportSave = useCallback((vp: ViewportState) => {
    if (viewportSaveTimerRef.current !== null) {
      window.clearTimeout(viewportSaveTimerRef.current);
    }
    viewportSaveTimerRef.current = window.setTimeout(() => {
      void saveViewport(vp);
    }, 180);
  }, []);

  const drawNowRef = useRef<() => void>(() => {});

  const drawNow = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const needsNextFrame = renderBoard(ctx, width, height, dpr, {
      items: itemsRef.current,
      bitmaps: bitmapsRef.current,
      viewport: viewportRef.current,
      selectedIds: selectedIdsRef.current,
      hoveredId: hoveredIdRef.current,
      marqueeRectWorld: marqueeRef.current,
      theme: themeRef.current,
      isResizing: interactionRef.current.type === 'resize',
      copyFlashUntil: copyFlashRef.current.until,
      copyFlashIds: copyFlashRef.current.ids,
    });

    if (needsNextFrame) {
      rafIdRef.current = window.requestAnimationFrame(() => {
        rafIdRef.current = null;
        drawNowRef.current();
      });
    }
  }, []);

  useEffect(() => {
    drawNowRef.current = drawNow;
  }, [drawNow]);

  const scheduleDraw = useCallback(() => {
    if (rafIdRef.current !== null) return;
    rafIdRef.current = window.requestAnimationFrame(() => {
      rafIdRef.current = null;
      drawNow();
    });
  }, [drawNow]);

  const syncItems = useCallback(
    (nextItems: CanvasItem[], persist = true) => {
      const sorted = [...nextItems].sort((a, b) => a.zIndex - b.zIndex);
      itemsRef.current = sorted;
      setItemsState(sorted);
      scheduleDraw();
      if (persist) {
        void saveItemsSnapshot(sorted);
      }
    },
    [scheduleDraw]
  );

  const syncSelection = useCallback(
    (nextIds: Set<string>) => {
      selectedIdsRef.current = nextIds;
      setSelectedIdsState(new Set(nextIds));
      scheduleDraw();
    },
    [scheduleDraw]
  );

  const syncViewport = useCallback(
    (nextVp: ViewportState) => {
      viewportRef.current = nextVp;
      setViewportState({ ...nextVp });
      scheduleDraw();
      scheduleViewportSave(nextVp);
    },
    [scheduleDraw, scheduleViewportSave]
  );

  const pushUndoSnapshot = useCallback((snapshot: CanvasItem[]) => {
    undoStackRef.current.push(cloneItems(snapshot));
    if (undoStackRef.current.length > 50) {
      undoStackRef.current.shift();
    }
    redoStackRef.current = [];
  }, []);

  // Load persisted board on startup
  useEffect(() => {
    let active = true;
    const bitmaps = bitmapsRef.current;

    async function init() {
      const data = await loadBoard();
      if (!active) return;

      const resolvedTheme: ThemeMode = data.theme ?? getInitialTheme();

      themeRef.current = resolvedTheme;
      setTheme(resolvedTheme);
      document.documentElement.setAttribute('data-theme', resolvedTheme);
      document.documentElement.style.colorScheme = resolvedTheme;

      blobsRef.current = data.blobs;

      if (data.viewport) {
        viewportRef.current = data.viewport;
        setViewportState(data.viewport);
      } else {
        const w = canvasRef.current?.clientWidth || window.innerWidth;
        const h = canvasRef.current?.clientHeight || window.innerHeight;
        const initialVp = { panX: w / 2, panY: h / 2, zoom: 1 };
        viewportRef.current = initialVp;
        setViewportState(initialVp);
      }

      syncItems(data.items, false);
      setIsLoaded(true);

      // Decode bitmaps incrementally
      for (const [blobId, blob] of data.blobs.entries()) {
        try {
          const bitmap = await createImageBitmapFromBlob(blob);
          if (!active) {
            bitmap.close();
            return;
          }
          bitmapsRef.current.set(blobId, bitmap);
          scheduleDraw();
        } catch {
          // Skip corrupted image entry gracefully
        }
      }
    }

    void init();

    return () => {
      active = false;
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      if (viewportSaveTimerRef.current !== null) {
        window.clearTimeout(viewportSaveTimerRef.current);
        viewportSaveTimerRef.current = null;
      }
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      for (const bitmap of bitmaps.values()) {
        bitmap.close();
      }
      bitmaps.clear();
    };
  }, [scheduleDraw, syncItems]);

  // Keep canvas sized cleanly with ResizeObserver
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const updateSize = () => {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      setCanvasSize({ width, height });
      drawNow();
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [drawNow]);

  // Add pasted / dropped / uploaded image files onto canvas
  const addImageFiles = useCallback(
    async (files: File[], targetScreenPoint?: Point) => {
      const imageFiles = files.filter(isImageFile);
      if (imageFiles.length === 0) return;

      const canvasW = canvasRef.current?.clientWidth || window.innerWidth;
      const canvasH = canvasRef.current?.clientHeight || window.innerHeight;
      const anchorScreen = targetScreenPoint ??
        lastPointerScreenRef.current ?? {
          x: canvasW / 2,
          y: canvasH / 2,
        };

      // Cascade offset if pasting repeatedly at the same spot
      const dist = Math.hypot(
        anchorScreen.x - pasteCascadeRef.current.x,
        anchorScreen.y - pasteCascadeRef.current.y
      );
      if (dist < 14) {
        pasteCascadeRef.current.count += 1;
      } else {
        pasteCascadeRef.current = { x: anchorScreen.x, y: anchorScreen.y, count: 0 };
      }

      const baseCascade = (pasteCascadeRef.current.count % 8) * 24;
      const vp = viewportRef.current;
      let maxZ = itemsRef.current.reduce((m, it) => Math.max(m, it.zIndex), 0);
      const addedItems: CanvasItem[] = [];

      for (let i = 0; i < imageFiles.length; i++) {
        const file = imageFiles[i];
        try {
          const bitmap = await createImageBitmapFromBlob(file);
          const blobId = makeId();
          blobsRef.current.set(blobId, file);
          bitmapsRef.current.set(blobId, bitmap);
          void saveBlob(blobId, file);

          const { width, height } = calculateInitialDisplaySize(
            bitmap.width,
            bitmap.height,
            canvasW,
            canvasH,
            vp.zoom
          );

          const offsetScreen = baseCascade + i * 26;
          const worldCenter = screenToWorld(
            anchorScreen.x + offsetScreen,
            anchorScreen.y + offsetScreen,
            vp
          );

          maxZ += 1;
          addedItems.push({
            id: makeId(),
            blobId,
            x: worldCenter.x - width / 2,
            y: worldCenter.y - height / 2,
            width,
            height,
            naturalWidth: bitmap.width,
            naturalHeight: bitmap.height,
            zIndex: maxZ,
            createdAt: Date.now(),
          });
        } catch {
          showToast('Could not read image format', true);
        }
      }

      if (addedItems.length > 0) {
        pushUndoSnapshot(itemsRef.current);
        syncItems([...itemsRef.current, ...addedItems], true);
        syncSelection(new Set(addedItems.map((it) => it.id)));
      }
    },
    [pushUndoSnapshot, showToast, syncItems, syncSelection]
  );

  // Copy selected screenshot(s) to OS clipboard
  const handleCopySelected = useCallback(async () => {
    const selected = itemsRef.current.filter((item) =>
      selectedIdsRef.current.has(item.id)
    );
    if (selected.length === 0) {
      if (itemsRef.current.length > 0) {
        showToast('Select an image to copy');
      }
      return;
    }

    try {
      const count = await copySelectionToClipboard(
        selected,
        bitmapsRef.current,
        blobsRef.current
      );
      copyFlashRef.current = {
        until: performance.now() + 360,
        ids: new Set(selected.map((s) => s.id)),
      };
      scheduleDraw();
      showToast(
        count === 1 ? 'Copied screenshot' : `Copied ${count} screenshots`
      );
    } catch (err) {
      const msg =
        err instanceof Error && err.message.includes('HTTPS')
          ? 'Clipboard requires localhost or HTTPS'
          : 'Clipboard copy blocked by browser';
      showToast(msg, true);
    }
  }, [scheduleDraw, showToast]);

  const handleDeleteSelected = useCallback(() => {
    if (selectedIdsRef.current.size === 0) return;
    pushUndoSnapshot(itemsRef.current);
    const remaining = itemsRef.current.filter(
      (item) => !selectedIdsRef.current.has(item.id)
    );
    syncItems(remaining, true);
    syncSelection(new Set());
  }, [pushUndoSnapshot, syncItems, syncSelection]);

  const handleDuplicateSelected = useCallback(() => {
    const selected = itemsRef.current.filter((item) =>
      selectedIdsRef.current.has(item.id)
    );
    if (selected.length === 0) return;

    pushUndoSnapshot(itemsRef.current);
    let maxZ = itemsRef.current.reduce((m, it) => Math.max(m, it.zIndex), 0);
    const offset = 28 / viewportRef.current.zoom;

    const duplicates: CanvasItem[] = selected.map((item) => {
      maxZ += 1;
      return {
        ...item,
        id: makeId(),
        x: item.x + offset,
        y: item.y + offset,
        zIndex: maxZ,
        createdAt: Date.now(),
      };
    });

    syncItems([...itemsRef.current, ...duplicates], true);
    syncSelection(new Set(duplicates.map((d) => d.id)));
  }, [pushUndoSnapshot, syncItems, syncSelection]);

  const handleResetNativeSize = useCallback(() => {
    if (selectedIdsRef.current.size !== 1) return;
    const targetId = Array.from(selectedIdsRef.current)[0];
    const target = itemsRef.current.find((it) => it.id === targetId);
    if (!target) return;

    pushUndoSnapshot(itemsRef.current);
    const next = itemsRef.current.map((item) => {
      if (item.id !== targetId) return item;
      const cx = item.x + item.width / 2;
      const cy = item.y + item.height / 2;
      return {
        ...item,
        x: cx - item.naturalWidth / 2,
        y: cy - item.naturalHeight / 2,
        width: item.naturalWidth,
        height: item.naturalHeight,
      };
    });
    syncItems(next, true);
  }, [pushUndoSnapshot, syncItems]);

  const handleBringToFront = useCallback(() => {
    if (selectedIdsRef.current.size === 0) return;
    let maxZ = itemsRef.current.reduce((m, it) => Math.max(m, it.zIndex), 0);
    const selected = itemsRef.current
      .filter((it) => selectedIdsRef.current.has(it.id))
      .sort((a, b) => a.zIndex - b.zIndex);

    if (selected.every((it) => it.zIndex >= maxZ)) return;

    pushUndoSnapshot(itemsRef.current);
    const zMap = new Map<string, number>();
    for (const item of selected) {
      maxZ += 1;
      zMap.set(item.id, maxZ);
    }

    const next = itemsRef.current.map((item) => {
      const nextZ = zMap.get(item.id);
      return nextZ !== undefined ? { ...item, zIndex: nextZ } : item;
    });
    syncItems(next, true);
  }, [pushUndoSnapshot, syncItems]);

  const handleUndo = useCallback(() => {
    const prev = undoStackRef.current.pop();
    if (!prev) return;
    redoStackRef.current.push(cloneItems(itemsRef.current));
    syncItems(prev, true);
    const validIds = new Set(prev.map((it) => it.id));
    const nextSel = new Set(
      Array.from(selectedIdsRef.current).filter((id) => validIds.has(id))
    );
    syncSelection(nextSel);
  }, [syncItems, syncSelection]);

  const handleRedo = useCallback(() => {
    const next = redoStackRef.current.pop();
    if (!next) return;
    undoStackRef.current.push(cloneItems(itemsRef.current));
    syncItems(next, true);
    const validIds = new Set(next.map((it) => it.id));
    const nextSel = new Set(
      Array.from(selectedIdsRef.current).filter((id) => validIds.has(id))
    );
    syncSelection(nextSel);
  }, [syncItems, syncSelection]);

  const handleFitAll = useCallback(() => {
    const w = canvasRef.current?.clientWidth || window.innerWidth;
    const h = canvasRef.current?.clientHeight || window.innerHeight;
    syncViewport(computeFitViewport(itemsRef.current, w, h, 80));
  }, [syncViewport]);

  const handleResetZoom = useCallback(() => {
    const w = canvasRef.current?.clientWidth || window.innerWidth;
    const h = canvasRef.current?.clientHeight || window.innerHeight;
    syncViewport(zoomAtPoint(viewportRef.current, 1, w / 2, h / 2));
  }, [syncViewport]);

  const handleZoomStep = useCallback(
    (factor: number) => {
      const w = canvasRef.current?.clientWidth || window.innerWidth;
      const h = canvasRef.current?.clientHeight || window.innerHeight;
      const nextZoom = clampZoom(viewportRef.current.zoom * factor);
      syncViewport(zoomAtPoint(viewportRef.current, nextZoom, w / 2, h / 2));
    },
    [syncViewport]
  );

  const handleToggleTheme = useCallback(() => {
    const next: ThemeMode = themeRef.current === 'dark' ? 'light' : 'dark';
    themeRef.current = next;
    setTheme(next);
    document.documentElement.setAttribute('data-theme', next);
    document.documentElement.style.colorScheme = next;
    void saveTheme(next);
    scheduleDraw();
  }, [scheduleDraw]);

  const handleClearBoard = useCallback(() => {
    if (itemsRef.current.length === 0) return;
    pushUndoSnapshot(itemsRef.current);
    syncItems([], true);
    syncSelection(new Set());
    void clearBoardStorage();
    showToast('Board cleared');
  }, [pushUndoSnapshot, showToast, syncItems, syncSelection]);

  // Global paste listener
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const active = document.activeElement;
      if (
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement
      ) {
        return;
      }
      const files = extractImagesFromClipboardEvent(e);
      if (files.length > 0) {
        e.preventDefault();
        void addImageFiles(files);
      }
    };

    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [addImageFiles]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const active = document.activeElement;
      if (
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement
      ) {
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        spacePressedRef.current = true;
        if (interactionRef.current.type === 'none') {
          setCursorStyle('grab');
        }
        return;
      }

      if (mod && key === 'c') {
        if (selectedIdsRef.current.size > 0) {
          e.preventDefault();
          void handleCopySelected();
        }
        return;
      }

      if (mod && key === 'a') {
        if (itemsRef.current.length > 0) {
          e.preventDefault();
          syncSelection(new Set(itemsRef.current.map((it) => it.id)));
        }
        return;
      }

      if (mod && key === 'd') {
        if (selectedIdsRef.current.size > 0) {
          e.preventDefault();
          handleDuplicateSelected();
        }
        return;
      }

      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }

      if (mod && key === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIdsRef.current.size > 0) {
        e.preventDefault();
        handleDeleteSelected();
        return;
      }

      if (e.key === 'Escape') {
        if (selectedIdsRef.current.size > 0) {
          syncSelection(new Set());
        }
        return;
      }

      if (!mod && key === 'v') {
        toolRef.current = 'select';
        setTool('select');
        setCursorStyle('default');
        return;
      }

      if (!mod && key === 'h') {
        toolRef.current = 'hand';
        setTool('hand');
        setCursorStyle('grab');
        return;
      }

      if (!mod && key === 'f') {
        if (itemsRef.current.length > 0) {
          e.preventDefault();
          handleFitAll();
        }
        return;
      }

      if ((mod && key === '0') || (!mod && key === '0')) {
        e.preventDefault();
        handleResetZoom();
        return;
      }

      if (key === '=' || key === '+') {
        e.preventDefault();
        handleZoomStep(1.2);
        return;
      }

      if (key === '-' || key === '_') {
        e.preventDefault();
        handleZoomStep(1 / 1.2);
        return;
      }

      if (
        !mod &&
        selectedIdsRef.current.size > 0 &&
        (e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight')
      ) {
        e.preventDefault();
        const step = (e.shiftKey ? 10 : 1) / viewportRef.current.zoom;
        const dx =
          e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy =
          e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;

        if (!e.repeat) {
          pushUndoSnapshot(itemsRef.current);
        }
        const next = itemsRef.current.map((item) =>
          selectedIdsRef.current.has(item.id)
            ? { ...item, x: item.x + dx, y: item.y + dy }
            : item
        );
        syncItems(next, true);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        spacePressedRef.current = false;
        if (interactionRef.current.type === 'none') {
          setCursorStyle(toolRef.current === 'hand' ? 'grab' : 'default');
        }
      }
    };

    const onBlur = () => {
      spacePressedRef.current = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [
    handleCopySelected,
    handleDeleteSelected,
    handleDuplicateSelected,
    handleFitAll,
    handleRedo,
    handleResetZoom,
    handleUndo,
    handleZoomStep,
    pushUndoSnapshot,
    syncItems,
    syncSelection,
  ]);

  // Non-passive wheel listener for smooth zoom-to-cursor & trackpad panning
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      if (e.ctrlKey || e.metaKey) {
        const clampedDelta = Math.max(-120, Math.min(120, e.deltaY));
        const factor = Math.exp(-clampedDelta * 0.0025);
        const vp = viewportRef.current;
        const nextVp = zoomAtPoint(vp, vp.zoom * factor, sx, sy);
        syncViewport(nextVp);
      } else {
        const vp = viewportRef.current;
        const dx = e.shiftKey && e.deltaX === 0 ? e.deltaY : e.deltaX;
        const dy = e.shiftKey && e.deltaX === 0 ? 0 : e.deltaY;
        syncViewport({
          ...vp,
          panX: vp.panX - dx,
          panY: vp.panY - dy,
        });
      }
    };

    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [syncViewport]);

  // Cursor helpers
  const updateHoverCursor = useCallback((screenX: number, screenY: number) => {
    if (spacePressedRef.current || toolRef.current === 'hand') {
      hoveredIdRef.current = null;
      hoveredHandleRef.current = null;
      setCursorStyle('grab');
      return;
    }

    const vp = viewportRef.current;
    if (selectedIdsRef.current.size === 1) {
      const selId = Array.from(selectedIdsRef.current)[0];
      const selItem = itemsRef.current.find((it) => it.id === selId);
      if (selItem) {
        const handle = hitTestHandle(screenX, screenY, selItem, vp);
        if (handle) {
          hoveredHandleRef.current = handle;
          hoveredIdRef.current = selItem.id;
          setCursorStyle(
            handle === 'nw' || handle === 'se' ? 'nwse-resize' : 'nesw-resize'
          );
          return;
        }
      }
    }

    hoveredHandleRef.current = null;
    const world = screenToWorld(screenX, screenY, vp);
    const hit = hitTestItem(world.x, world.y, itemsRef.current);
    const prevHover = hoveredIdRef.current;
    hoveredIdRef.current = hit ? hit.id : null;
    setCursorStyle(hit ? 'move' : 'default');

    if (prevHover !== hoveredIdRef.current) {
      scheduleDraw();
    }
  }, [scheduleDraw]);

  // Pointer interactions on canvas
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer events without active pointerId
    }

    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    lastPointerScreenRef.current = { x: sx, y: sy };

    const vp = viewportRef.current;

    // Middle-mouse, Space+drag, or Hand tool -> Pan
    if (
      e.button === 1 ||
      (e.button === 0 && (spacePressedRef.current || toolRef.current === 'hand'))
    ) {
      interactionRef.current = {
        type: 'pan',
        startScreen: { x: sx, y: sy },
        startPan: { x: vp.panX, y: vp.panY },
      };
      setIsInteracting(true);
      setCursorStyle('grabbing');
      return;
    }

    if (e.button !== 0) return;

    // Check resize handles if 1 item is selected
    if (selectedIdsRef.current.size === 1) {
      const selId = Array.from(selectedIdsRef.current)[0];
      const selItem = itemsRef.current.find((it) => it.id === selId);
      if (selItem) {
        const handle = hitTestHandle(sx, sy, selItem, vp);
        if (handle) {
          interactionRef.current = {
            type: 'resize',
            itemId: selItem.id,
            handle,
            origRect: {
              x: selItem.x,
              y: selItem.y,
              width: selItem.width,
              height: selItem.height,
            },
            aspect: selItem.width / Math.max(1, selItem.height),
            beforeSnapshot: cloneItems(itemsRef.current),
            moved: false,
          };
          setIsInteracting(true);
          scheduleDraw();
          return;
        }
      }
    }

    // Check item hit
    const world = screenToWorld(sx, sy, vp);
    const hit = hitTestItem(world.x, world.y, itemsRef.current);

    if (hit) {
      let nextSelected: Set<string>;
      if (e.shiftKey) {
        nextSelected = new Set(selectedIdsRef.current);
        if (nextSelected.has(hit.id)) {
          nextSelected.delete(hit.id);
        } else {
          nextSelected.add(hit.id);
        }
        syncSelection(nextSelected);
        if (!nextSelected.has(hit.id)) {
          return;
        }
      } else if (selectedIdsRef.current.has(hit.id)) {
        nextSelected = selectedIdsRef.current;
      } else {
        nextSelected = new Set([hit.id]);
        syncSelection(nextSelected);
      }

      const initialPositions = new Map<string, Point>();
      for (const item of itemsRef.current) {
        if (nextSelected.has(item.id)) {
          initialPositions.set(item.id, { x: item.x, y: item.y });
        }
      }

      interactionRef.current = {
        type: 'drag',
        startWorld: world,
        initialPositions,
        beforeSnapshot: cloneItems(itemsRef.current),
        moved: false,
      };
      setIsInteracting(true);
      setCursorStyle('move');
      return;
    }

    // Empty canvas -> Marquee selection
    if (!e.shiftKey && selectedIdsRef.current.size > 0) {
      syncSelection(new Set());
    }
    interactionRef.current = {
      type: 'marquee',
      startWorld: world,
      currentWorld: world,
      additive: e.shiftKey,
      initialSelected: new Set(selectedIdsRef.current),
    };
    marqueeRef.current = { x: world.x, y: world.y, width: 0, height: 0 };
    setIsInteracting(true);
    scheduleDraw();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    lastPointerScreenRef.current = { x: sx, y: sy };

    const state = interactionRef.current;

    if (state.type === 'none') {
      updateHoverCursor(sx, sy);
      return;
    }

    if (state.type === 'pan') {
      const dx = sx - state.startScreen.x;
      const dy = sy - state.startScreen.y;
      syncViewport({
        ...viewportRef.current,
        panX: state.startPan.x + dx,
        panY: state.startPan.y + dy,
      });
      return;
    }

    const vp = viewportRef.current;
    const world = screenToWorld(sx, sy, vp);

    if (state.type === 'drag') {
      const dx = world.x - state.startWorld.x;
      const dy = world.y - state.startWorld.y;
      if (Math.hypot(dx * vp.zoom, dy * vp.zoom) > 1.5) {
        state.moved = true;
      }

      itemsRef.current = itemsRef.current.map((item) => {
        const initPos = state.initialPositions.get(item.id);
        if (!initPos) return item;
        return {
          ...item,
          x: initPos.x + dx,
          y: initPos.y + dy,
        };
      });
      scheduleDraw();
      return;
    }

    if (state.type === 'resize') {
      const { origRect, handle, aspect } = state;
      const anchorX =
        handle === 'nw' || handle === 'sw'
          ? origRect.x + origRect.width
          : origRect.x;
      const anchorY =
        handle === 'nw' || handle === 'ne'
          ? origRect.y + origRect.height
          : origRect.y;

      const rawW =
        handle === 'nw' || handle === 'sw'
          ? anchorX - world.x
          : world.x - anchorX;
      const rawH =
        handle === 'nw' || handle === 'ne'
          ? anchorY - world.y
          : world.y - anchorY;

      const minWorld = Math.max(16, 20 / vp.zoom);
      let newW: number;
      let newH: number;

      if (e.shiftKey) {
        newW = Math.max(minWorld, rawW);
        newH = Math.max(minWorld, rawH);
      } else {
        const minScale = Math.max(
          minWorld / origRect.width,
          minWorld / origRect.height
        );
        const scale = Math.max(
          minScale,
          rawW / origRect.width,
          rawH / origRect.height
        );
        newW = origRect.width * scale;
        newH = newW / aspect;
      }

      const newX =
        handle === 'nw' || handle === 'sw' ? anchorX - newW : anchorX;
      const newY =
        handle === 'nw' || handle === 'ne' ? anchorY - newH : anchorY;

      state.moved = true;
      itemsRef.current = itemsRef.current.map((item) =>
        item.id === state.itemId
          ? { ...item, x: newX, y: newY, width: newW, height: newH }
          : item
      );
      scheduleDraw();
      return;
    }

    if (state.type === 'marquee') {
      state.currentWorld = world;
      const x = Math.min(state.startWorld.x, world.x);
      const y = Math.min(state.startWorld.y, world.y);
      const width = Math.abs(world.x - state.startWorld.x);
      const height = Math.abs(world.y - state.startWorld.y);
      const box = { x, y, width, height };
      marqueeRef.current = box;

      const nextSel = state.additive
        ? new Set(state.initialSelected)
        : new Set<string>();

      for (const item of itemsRef.current) {
        if (rectsIntersect(box, item)) {
          nextSel.add(item.id);
        }
      }
      syncSelection(nextSel);
    }
  };

  const finishInteraction = () => {
    const state = interactionRef.current;
    interactionRef.current = { type: 'none' };
    marqueeRef.current = null;
    setIsInteracting(false);

    if (state.type === 'drag' && state.moved) {
      pushUndoSnapshot(state.beforeSnapshot);
      syncItems(itemsRef.current, true);
    } else if (state.type === 'resize' && state.moved) {
      pushUndoSnapshot(state.beforeSnapshot);
      syncItems(itemsRef.current, true);
    } else {
      scheduleDraw();
    }

    if (spacePressedRef.current || toolRef.current === 'hand') {
      setCursorStyle('grab');
    } else if (lastPointerScreenRef.current) {
      updateHoverCursor(
        lastPointerScreenRef.current.x,
        lastPointerScreenRef.current.y
      );
    } else {
      setCursorStyle('default');
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const world = screenToWorld(sx, sy, viewportRef.current);
    const hit = hitTestItem(world.x, world.y, itemsRef.current);
    if (hit) {
      syncViewport(
        computeFitViewport([hit], canvas.clientWidth, canvas.clientHeight, 96)
      );
    }
  };

  // Drag-and-drop image files onto window
  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.dataTransfer?.types.includes('Files')) {
      e.preventDefault();
      dragEnterCounterRef.current += 1;
      setIsDraggingFileOver(true);
    }
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.dataTransfer?.types.includes('Files')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.dataTransfer?.types.includes('Files')) {
      e.preventDefault();
      dragEnterCounterRef.current = Math.max(0, dragEnterCounterRef.current - 1);
      if (dragEnterCounterRef.current === 0) {
        setIsDraggingFileOver(false);
      }
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragEnterCounterRef.current = 0;
    setIsDraggingFileOver(false);

    const files = extractImagesFromDataTransfer(e.dataTransfer);
    if (files.length === 0) return;

    const rect = canvasRef.current?.getBoundingClientRect();
    const point = rect
      ? { x: e.clientX - rect.left, y: e.clientY - rect.top }
      : undefined;
    void addImageFiles(files, point);
  };

  const selectedItems = itemsState.filter((item) => selectedIdsState.has(item.id));
  const allItemsMaxZ = itemsState.reduce((m, it) => Math.max(m, it.zIndex), 0);

  return (
    <div
      className="board-root"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <canvas
        ref={canvasRef}
        className="board-canvas"
        style={{ cursor: cursorStyle }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishInteraction}
        onPointerCancel={finishInteraction}
        onDoubleClick={handleDoubleClick}
      />

      {isLoaded && itemsState.length === 0 && (
        <div className="empty-state">
          <div className="empty-state-inner">
            <div className="empty-state-icon">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4" width="18" height="16" rx="2.5" />
                <circle cx="8.5" cy="9.5" r="1.5" />
                <path d="M21 15l-4.5-4.5L7 20" />
              </svg>
            </div>
            <div className="empty-state-title">Paste screenshots anywhere</div>
            <div className="empty-state-sub">
              <span>Press</span>
              <kbd>Ctrl</kbd>
              <kbd>V</kbd>
              <span>or drop images. Auto-saved locally.</span>
            </div>
          </div>
        </div>
      )}

      {!isInteracting && (
        <SelectionBar
          selectedItems={selectedItems}
          viewport={viewportState}
          canvasWidth={canvasSize.width}
          canvasHeight={canvasSize.height}
          allItemsMaxZ={allItemsMaxZ}
          onCopy={() => void handleCopySelected()}
          onResetNativeSize={handleResetNativeSize}
          onBringToFront={handleBringToFront}
          onDelete={handleDeleteSelected}
        />
      )}

      <BottomHud
        tool={tool}
        onToolChange={(next) => {
          toolRef.current = next;
          setTool(next);
          setCursorStyle(next === 'hand' ? 'grab' : 'default');
        }}
        zoom={viewportState.zoom}
        onZoomIn={() => handleZoomStep(1.25)}
        onZoomOut={() => handleZoomStep(1 / 1.25)}
        onResetZoom={handleResetZoom}
        onFitAll={handleFitAll}
        onUploadFiles={(files) => void addImageFiles(files)}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        itemCount={itemsState.length}
        onClearBoard={handleClearBoard}
      />

      <CreditBar onCopied={showToast} />

      <Toast toast={toast} />

      {isDraggingFileOver && (
        <div className="drop-overlay">
          <div className="drop-overlay-pill">Drop screenshot to place on canvas</div>
        </div>
      )}
    </div>
  );
}

export default App;
