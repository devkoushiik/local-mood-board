import React, { useEffect, useRef, useState } from 'react';
import coffeeCupIcon from '../assets/coffee-cup.png';

interface CreditBarProps {
  onCopied: (message: string, isError?: boolean) => void;
}

const SUPPORT_NUMBER = '01796297945';

export const CreditBar: React.FC<CreditBarProps> = ({ onCopied }) => {
  const [copied, setCopied] = useState(false);
  const resetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  const handleCopyNumber = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(SUPPORT_NUMBER);
      } else {
        const input = document.createElement('input');
        input.value = SUPPORT_NUMBER;
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        document.body.removeChild(input);
      }
      setCopied(true);
      onCopied(`Copied bKash / Nagad: ${SUPPORT_NUMBER}`);
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
      resetTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        resetTimerRef.current = null;
      }, 1800);
    } catch {
      onCopied(`bKash / Nagad: ${SUPPORT_NUMBER}`);
    }
  };

  return (
    <aside className="credit-container" aria-label="Developer credit and support">
      <div className="credit-bar">
        <span className="credit-author">
          Developed by <strong>Koushik Ahmed</strong>
        </span>

        <div className="hud-divider" />

        <button
          type="button"
          className={`credit-coffee-btn ${copied ? 'is-copied' : ''}`}
          onClick={() => void handleCopyNumber()}
          title={`Click to copy bKash / Nagad number: ${SUPPORT_NUMBER}`}
          aria-label={`Buy me a coffee via bKash or Nagad ${SUPPORT_NUMBER}`}
        >
          <span className="coffee-shimmer" aria-hidden="true" />

          <span className="coffee-icon-wrap" aria-hidden="true">
            <span className="coffee-glow" />
            <span className="coffee-steam">
              <span />
              <span />
            </span>
            <img
              src={coffeeCupIcon}
              alt=""
              className="coffee-cup-img"
              draggable={false}
            />
          </span>

          <span className="coffee-cta">Buy me a coffee</span>

          <span className="coffee-wallet-chip">
            <span className="wallet-group">
              <span className="wallet-tag wallet-bkash">
                <span className="wallet-dot" />
                bKash
              </span>
              <span className="wallet-sep">/</span>
              <span className="wallet-tag wallet-nagad">
                <span className="wallet-dot" />
                Nagad
              </span>
            </span>

            <span className="wallet-divider" aria-hidden="true" />

            <span className="credit-number">{SUPPORT_NUMBER}</span>

            <span className="credit-copy-indicator" aria-hidden="true">
              {copied ? (
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
              ) : (
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect x="9" y="9" width="13" height="13" rx="2" />
                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                </svg>
              )}
            </span>
          </span>
        </button>
      </div>
    </aside>
  );
};
