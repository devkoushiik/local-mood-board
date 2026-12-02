import React from 'react';
import { getItemsBounds, worldToScreen } from '../engine/coordinates';
import { CanvasItem, ViewportState } from '../types/board';

interface SelectionBarProps {
  selectedItems: CanvasItem[];
  viewport: ViewportState;
  canvasWidth: number;
  canvasHeight: number;
  allItemsMaxZ: number;
  onCopy: () => void;
  onResetNativeSize: () => void;
  onBringToFront: () => void;
  onDelete: () => void;
}

export const SelectionBar: React.FC<SelectionBarProps> = ({
  selectedItems,
  viewport,
  canvasWidth,
  canvasHeight,
  allItemsMaxZ,
  onCopy,
  onResetNativeSize,
  onBringToFront,
  onDelete,
}) => {
  if (selectedItems.length === 0 || canvasWidth === 0 || canvasHeight === 0) {
    return null;
  }

  const bounds = getItemsBounds(selectedItems);
  if (!bounds) return null;

  const tl = worldToScreen(bounds.x, bounds.y, viewport);
  const br = worldToScreen(
    bounds.x + bounds.width,
    bounds.y + bounds.height,
    viewport
  );

  // Hide bar if selection is completely offscreen
  if (br.x < 0 || br.y < 0 || tl.x > canvasWidth || tl.y > canvasHeight) {
    return null;
  }

  const centerX = Math.max(130, Math.min(canvasWidth - 130, (tl.x + br.x) / 2));
  const preferTop = tl.y - 50;
  const top =
    preferTop >= 14
      ? Math.min(preferTop, canvasHeight - 104)
      : Math.min(Math.max(14, br.y + 14), canvasHeight - 104);

  const single = selectedItems.length === 1 ? selectedItems[0] : null;
  const isNativeSize =
    single !== null &&
    Math.abs(single.width - single.naturalWidth) < 2 &&
    Math.abs(single.height - single.naturalHeight) < 2;

  const alreadyOnFront = selectedItems.every((item) => item.zIndex >= allItemsMaxZ);

  return (
    <div
      className="selection-bar"
      style={{ left: `${centerX}px`, top: `${top}px` }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        className="selection-copy-btn"
        onClick={onCopy}
        title="Copy screenshot to clipboard (Ctrl+C)"
      >
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="9" y="9" width="13" height="13" rx="2" />
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
        </svg>
        <span>
          {selectedItems.length > 1 ? `Copy (${selectedItems.length})` : 'Copy'}
        </span>
      </button>

      {single && (
        <span className="selection-bar-meta">
          {single.naturalWidth} × {single.naturalHeight}
        </span>
      )}

      {single && !isNativeSize && (
        <button
          type="button"
          className="hud-btn"
          onClick={onResetNativeSize}
          title="Reset to 1:1 original resolution"
        >
          1:1
        </button>
      )}

      {!alreadyOnFront && (
        <button
          type="button"
          className="hud-btn"
          onClick={onBringToFront}
          title="Bring to front"
          aria-label="Bring to front"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
            <rect x="8" y="8" width="12" height="12" rx="2" />
            <path d="M4 16V6a2 2 0 0 1 2-2h10" />
          </svg>
        </button>
      )}

      <button
        type="button"
        className="hud-btn is-danger"
        onClick={onDelete}
        title="Delete selected (Del)"
        aria-label="Delete selected"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
        </svg>
      </button>
    </div>
  );
};

