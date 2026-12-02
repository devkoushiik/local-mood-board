import React, { useState } from 'react';
import { ThemeMode, ToolMode } from '../types/board';

interface BottomHudProps {
  tool: ToolMode;
  onToolChange: (tool: ToolMode) => void;
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetZoom: () => void;
  onFitAll: () => void;
  onUploadFiles: (files: File[]) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  itemCount: number;
  onClearBoard: () => void;
}

export const BottomHud: React.FC<BottomHudProps> = ({
  tool,
  onToolChange,
  zoom,
  onZoomIn,
  onZoomOut,
  onResetZoom,
  onFitAll,
  onUploadFiles,
  theme,
  onToggleTheme,
  itemCount,
  onClearBoard,
}) => {
  const [confirmClear, setConfirmClear] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (fileList && fileList.length > 0) {
      onUploadFiles(Array.from(fileList));
    }
    e.target.value = '';
  };

  return (
    <div className="hud-container">
      {confirmClear && (
        <div className="hud-popover confirm-popover" role="dialog" aria-label="Confirm clear board">
          <span className="confirm-text">
            Clear {itemCount} {itemCount === 1 ? 'image' : 'images'}?
          </span>
          <button
            type="button"
            className="mini-btn"
            onClick={() => setConfirmClear(false)}
          >
            Cancel
          </button>
          <button
            type="button"
            className="mini-btn mini-btn-danger"
            onClick={() => {
              onClearBoard();
              setConfirmClear(false);
            }}
          >
            Clear
          </button>
        </div>
      )}

      {showShortcuts && (
        <div className="hud-popover shortcuts-popover" role="dialog" aria-label="Keyboard shortcuts">
          <div className="shortcut-row">
            <span>Paste image</span>
            <span className="shortcut-keys">
              <kbd>Ctrl</kbd>
              <kbd>V</kbd>
            </span>
          </div>
          <div className="shortcut-row">
            <span>Copy selected</span>
            <span className="shortcut-keys">
              <kbd>Ctrl</kbd>
              <kbd>C</kbd>
            </span>
          </div>
          <div className="shortcut-row">
            <span>Duplicate</span>
            <span className="shortcut-keys">
              <kbd>Ctrl</kbd>
              <kbd>D</kbd>
            </span>
          </div>
          <div className="shortcut-row">
            <span>Undo / Redo</span>
            <span className="shortcut-keys">
              <kbd>Ctrl</kbd>
              <kbd>Z</kbd>
            </span>
          </div>
          <div className="shortcut-row">
            <span>Pan canvas</span>
            <span className="shortcut-keys">
              <kbd>Space</kbd>
              <span>+ Drag</span>
            </span>
          </div>
          <div className="shortcut-row">
            <span>Zoom</span>
            <span className="shortcut-keys">
              <kbd>Ctrl</kbd>
              <span>+ Wheel</span>
            </span>
          </div>
          <div className="shortcut-row">
            <span>Fit all</span>
            <span className="shortcut-keys">
              <kbd>F</kbd>
            </span>
          </div>
          <div className="shortcut-row">
            <span>Delete</span>
            <span className="shortcut-keys">
              <kbd>Del</kbd>
            </span>
          </div>
        </div>
      )}

      <div className="hud-bar">
        <button
          type="button"
          className={`hud-btn ${tool === 'select' ? 'is-active' : ''}`}
          onClick={() => onToolChange('select')}
          title="Select tool (V)"
          aria-label="Select tool"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 3l14 9-6.2 1.8L10 20z" />
          </svg>
        </button>

        <button
          type="button"
          className={`hud-btn ${tool === 'hand' ? 'is-active' : ''}`}
          onClick={() => onToolChange('hand')}
          title="Pan tool (H or hold Space)"
          aria-label="Pan tool"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
            <path d="M18 11V6a2 2 0 0 0-4 0v5" />
            <path d="M14 10V4a2 2 0 0 0-4 0v6" />
            <path d="M10 10.5V6a2 2 0 0 0-4 0v8" />
            <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.9-5.9-2.5L3.3 16a2 2 0 0 1 2.7-2.8L8 15" />
          </svg>
        </button>

        <div className="hud-divider" />

        <button
          type="button"
          className="hud-btn"
          onClick={onZoomOut}
          title="Zoom out (-)"
          aria-label="Zoom out"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
            <path d="M5 12h14" />
          </svg>
        </button>

        <button
          type="button"
          className="hud-btn hud-zoom-label"
          onClick={onResetZoom}
          title="Reset zoom to 100% (0)"
        >
          {Math.round(zoom * 100)}%
        </button>

        <button
          type="button"
          className="hud-btn"
          onClick={onZoomIn}
          title="Zoom in (+)"
          aria-label="Zoom in"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>

        <button
          type="button"
          className="hud-btn"
          onClick={onFitAll}
          disabled={itemCount === 0}
          title="Fit all images (F)"
          aria-label="Fit all images"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4" />
          </svg>
        </button>

        <div className="hud-divider" />

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={handleFileChange}
        />
        <button
          type="button"
          className="hud-btn"
          onClick={() => fileInputRef.current?.click()}
          title="Add image from disk"
          aria-label="Add image from disk"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="4" width="18" height="16" rx="2.5" />
            <circle cx="8.5" cy="9.5" r="1.5" />
            <path d="M21 15l-4.5-4.5L7 20" />
          </svg>
        </button>

        <button
          type="button"
          className="hud-btn"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          aria-label="Toggle theme"
        >
          {theme === 'dark' ? (
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
            </svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
            </svg>
          )}
        </button>

        <button
          type="button"
          className="hud-btn is-danger"
          disabled={itemCount === 0}
          onClick={() => {
            setShowShortcuts(false);
            setConfirmClear((prev) => !prev);
          }}
          title="Clear board"
          aria-label="Clear board"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
          </svg>
        </button>

        <button
          type="button"
          className={`hud-btn ${showShortcuts ? 'is-active' : ''}`}
          onClick={() => {
            setConfirmClear(false);
            setShowShortcuts((prev) => !prev);
          }}
          title="Keyboard shortcuts"
          aria-label="Keyboard shortcuts"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="9" />
            <path d="M9.5 9.5a2.5 2.5 0 0 1 4.8.8c0 1.6-2.3 2-2.3 3.2" />
            <circle cx="12" cy="17" r="0.6" fill="currentColor" />
          </svg>
        </button>
      </div>
    </div>
  );
};

